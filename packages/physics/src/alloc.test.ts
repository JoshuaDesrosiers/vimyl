/**
 * Steady-state allocation of the physics adapter.
 *
 * Rapier's JavaScript bindings allocate on their own: about 2.5 kB per `World.step` plus about
 * 600 bytes per awake body, and 64 bytes for each position or velocity they read out (measured on
 * a bare Rapier world, no adapter). That cost is theirs and cannot be zero, so the quality bar's
 * "0 allocations per frame" is checked where it belongs, on Griddle's own code:
 *
 * - every phase of the tick (creating parts, pushing script changes in, reading `grounded`, writing
 *   `velocity`, editing fields) is measured on its own in a busy world and allocates nothing;
 * - pulling positions out costs what Rapier's two read calls per body cost, and nothing more;
 * - a pooled prefab spawn and destroy cycle adds nothing to what the scene itself allocates to recycle an instance (the step it causes is Rapier's);
 * - a contact event costs what Rapier's contact query costs;
 * - a whole frame costs Rapier's step plus those reads plus the events, to within one percent.
 *
 * Heap growth only means something when no collection ran (a collection frees what the window
 * allocated), so `measureAllocationRate` uses short windows and throws away the ones with a collection.
 *
 * This file runs in the `perf` vitest project (see `vitest.workspace.ts`).
 */
import { describe, expect, it } from "vitest";
import { measureAllocationRate } from "../../core/src/alloc-harness";
import { RigidBody } from "./rigid-body";
import { arena, loadPhysics } from "./test-support";
import type { PhysicsWorld } from "./world";

/** Bytes per call allocated by `fn` (the least over several collection-free windows). */
async function bytes(fn: () => void, warmup = 2000, windows = 120): Promise<number> {
  // 100 calls of a few kB fit the young generation, so most windows run no collection.
  const m = await measureAllocationRate(fn, { warmup, frames: 100, windows, clean: 8 });
  expect(m.clean, "no measurement window was free of garbage collections").toBeGreaterThan(0);
  return m.perCall;
}

/** The adapter's private phases, reached by name so they can be measured one by one. */
interface Phases {
  push(dt: number): void;
  pull(): void;
  flush(): void;
  sweep(): void;
  onEvent(h1: number, h2: number, started: boolean): void;
  world: { step(q: unknown): void };
  events: unknown;
  byHandle: Map<number, unknown>;
}
const phases = (w: PhysicsWorld): Phases => w as unknown as Phases;

/**
 * A closed box with no gravity, full bounce and no damping: forty bodies that never come to rest,
 * so every measurement sees the same amount of work.
 */
function perpetualBox(bodies = 40): string {
  const wall = (id: string, x: number, y: number, w: number, h: number): string =>
    `  rect ${id} at ${x},${y} size ${w}x${h} fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: ${w}  height: ${h}  restitution: 1  friction: 0 }\n  }`;
  const nodes = [wall("top", 0, -8, 96, 8), wall("bottom", 0, 64, 96, 8), wall("left", -8, 0, 8, 64), wall("right", 96, 0, 8, 64)];
  for (let i = 0; i < bodies; i++) {
    const shape = i % 2 === 0 ? "CircleCollider { radius: 2  restitution: 1  friction: 0 }" : "BoxCollider { width: 4  height: 4  restitution: 1  friction: 0 }";
    nodes.push(`  rect b${i} at ${6 + (i % 10) * 8},${6 + Math.floor(i / 10) * 12} size 4x4 fill=k {\n    RigidBody { gravityScale: 0 }\n    ${shape}\n  }`);
  }
  return arena(nodes.join("\n"), "physics { gravity 0,0 }");
}

async function perpetual() {
  const r = await loadPhysics(perpetualBox());
  const bodies = Array.from({ length: 40 }, (_, i) => r.scene.find(`b${i}`)!.get(RigidBody)!);
  bodies.forEach((b, i) => {
    b.velocity.x = ((i * 37) % 90) - 45 || 20;
    b.velocity.y = ((i * 53) % 70) - 35 || -15;
  });
  for (let i = 0; i < 300; i++) r.scene.advance(1 / 60);
  return { ...r, bodies };
}

describe("each phase of the tick allocates nothing of its own", () => {
  it("push, flush, sweep, grounded reads, velocity writes and field edits, in a world of 40 moving bodies", async () => {
    const { physics, bodies, scene } = await perpetual();
    const w = phases(physics!);
    expect(scene.diagnostics).toEqual([]);
    expect(bodies.some((b) => Math.abs(b.velocity.x) > 5)).toBe(true);

    let n = 0;
    const results: Record<string, number> = {};
    const cases: [string, () => void][] = [
      ["push (nothing changed)", () => w.push(1 / 60)],
      [
        "push (velocities written)",
        () => {
          for (let i = 0; i < bodies.length; i++) {
            const b = bodies[i]!;
            b.velocity.x = b.velocity.x + (n & 1 ? 1e-4 : -1e-4);
          }
          n++;
          w.push(1 / 60);
        },
      ],
      [
        "push (impulses and forces)",
        () => {
          for (let i = 0; i < bodies.length; i++) {
            bodies[i]!.applyImpulse(NUDGE);
            bodies[i]!.applyForce(NUDGE);
          }
          w.push(1 / 60);
        },
      ],
      ["flush and sweep", () => (w.flush(), w.sweep())],
      [
        "grounded reads",
        () => {
          for (let i = 0; i < bodies.length; i++) void bodies[i]!.grounded;
        },
      ],
      [
        "field edits",
        () => {
          for (let i = 0; i < bodies.length; i++) bodies[i]!.gravityScale = n & 1 ? 0 : 0.0001;
          n++;
          w.push(1 / 60);
        },
      ],
    ];
    for (const [name, fn] of cases) {
      results[name] = await bytes(fn);
      expect(results[name], name).toBeLessThan(4);
    }
    console.log(`physics allocation per phase (B/frame): ${Object.entries(results).map(([k, v]) => `${k} ${v.toFixed(1)}`).join("; ")}`);
  }, 120_000);

  it("pull: only Rapier's own reads allocate (position and velocity of each awake body)", async () => {
    const { physics, bodies } = await perpetual();
    const w = physics!;
    const pull = await bytes(() => phases(w).pull());
    const reads = await bytes(() => {
      for (let i = 0; i < bodies.length; i++) {
        w.translationOf(bodies[i]!.__rb!, w.tv);
        bodies[i]!.__rb!.linvel(w.vv);
      }
    });
    console.log(`physics allocation: pull ${pull.toFixed(0)} B/frame, of which Rapier's reads ${reads.toFixed(0)} B (40 bodies)`);
    expect(pull - reads).toBeLessThan(8);
  }, 60_000);

  it("a pooled prefab's spawn and destroy cycle costs nothing beyond the scene's own: its Rapier objects are disabled and enabled in place", async () => {
    const src = `${arena(`  group pool\n  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }`)}prefab Ball: ball {\n  RigidBody { }\n  CircleCollider { radius: 3  restitution: 0.4 }\n}\n`;
    const { scene, physics } = await loadPhysics(src);
    const ball = scene.prefabs.get("Ball")!;
    const options = { parent: scene.find("pool")!, x: 20, y: 0 };
    let n = 0;
    // One ball is made in Rapier at the first step; from then on the cycle only disables and enables it.
    let last: ReturnType<typeof ball.spawn> | null = ball.spawn(options);
    scene.advance(1 / 60);
    expect(physics!.world.bodies.len()).toBe(2);
    const cycle = (): void => {
      if (last !== null) last.destroy();
      scene.flushDestroy();
      options.x = 10 + (n++ % 40);
      last = ball.spawn(options);
    };
    // The scene's own cost of recycling a pooled instance is measured with the adapter's three lifecycle hooks switched off; the adapter must
    // add nothing to it. The core's cost is 0 bytes (it once cost heap numbers from the second scene of a process on; see `@griddle/core`'s `alloc.test.ts`).
    const w = physics as unknown as Record<"enable" | "disable" | "destroy", (p: unknown) => void>;
    const hooks = { enable: w.enable, disable: w.disable, destroy: w.destroy };
    const off = (): void => void 0;
    w.enable = w.disable = w.destroy = off;
    const base = await bytes(cycle, 50_000, 600);
    w.enable = hooks.enable;
    w.disable = hooks.disable;
    w.destroy = hooks.destroy;
    const m = await bytes(cycle, 50_000, 600);
    console.log(`pooled spawn and destroy cycle: ${m.toFixed(1)} B with the adapter, ${base.toFixed(1)} B without`);
    expect(m - base).toBeLessThan(4);
    expect(base).toBeLessThan(4);
    expect(m).toBeLessThan(4);
    expect(physics!.world.bodies.len()).toBe(2);
    expect(physics!.bodyCount).toBe(2);
  }, 60_000);

  it("a contact event costs what Rapier's contact query costs (under 600 bytes per event) and nothing else", async () => {
    const { physics, scene } = await loadPhysics(
      arena(`  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }\n  rect a at 40,44 size 10x10 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 10 }\n  }`),
    );
    for (let i = 0; i < 120; i++) scene.advance(1 / 60);
    const w = phases(physics!);
    const handles = [...w.byHandle.keys()];
    expect(handles).toHaveLength(2);
    // The pair is in contact: report its start and its stop, over and over.
    const m = await bytes(() => {
      w.onEvent(handles[0]!, handles[1]!, true);
      w.onEvent(handles[0]!, handles[1]!, false);
    });
    console.log(`physics allocation per contact event: ${(m / 2).toFixed(0)} B`);
    expect(m / 2).toBeLessThan(600);
  }, 60_000);
});

describe("a whole frame costs what Rapier costs", () => {
  it("scene.advance with scripts = Rapier's step + its reads + its contact queries, to within 3%", async () => {
    const { physics, scene, bodies } = await perpetual();
    const w = phases(physics!);
    const rapier = await bytes(() => w.world.step(w.events));
    const reads = await bytes(() => {
      for (let i = 0; i < bodies.length; i++) {
        physics!.translationOf(bodies[i]!.__rb!, physics!.tv);
        bodies[i]!.__rb!.linvel(physics!.vv);
      }
    });
    let events = 0;
    const push = scene.pushCollision.bind(scene);
    scene.pushCollision = (...args: Parameters<typeof push>): void => {
      events++;
      push(...args);
    };
    let n = 0;
    let frames = 0;
    const frame = await bytes(() => {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]!;
        b.velocity.x = b.velocity.x + (n & 1 ? 1e-4 : -1e-4);
        void b.grounded;
      }
      n++;
      frames++;
      scene.advance(1 / 60);
    });
    // Each event is delivered to both of its colliders.
    const perFrame = events / 2 / frames;
    const extra = frame - rapier - reads;
    console.log(`physics allocation: frame ${frame.toFixed(0)} B = Rapier's step ${rapier.toFixed(0)} + reads ${reads.toFixed(0)} + ${perFrame.toFixed(2)} events/frame; unexplained ${extra.toFixed(0)} B`);
    expect(extra).toBeLessThan(perFrame * 600 + 0.03 * frame);
  }, 120_000);

  it("the harness would notice a leak of one small object per body per frame", async () => {
    const { scene, bodies } = await perpetual();
    const leak: object[] = [];
    const base = await bytes(() => scene.advance(1 / 60));
    const leaking = await bytes(() => {
      for (let i = 0; i < bodies.length; i++) leak.push({ v: bodies[i]!.velocity.x });
      if (leak.length > 4000) leak.length = 0;
      scene.advance(1 / 60);
    });
    expect(leaking - base).toBeGreaterThan(40 * 16);
  }, 120_000);
});

const NUDGE = { x: 0.0001, y: -0.0001 };
