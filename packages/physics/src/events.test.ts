import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Component, type Collision, type PhysicsBody } from "@griddle/core";
import { STATIC_BODY } from "./world";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

interface Seen {
  kind: "ce" | "cx" | "te" | "tx";
  other: string;
  body: PhysicsBody;
  nx: number;
  ny: number;
  px: number;
  py: number;
}

/** Records every callback it receives. The Collision object is pooled, so its values are copied. */
class Recorder extends Component {
  readonly seen: Seen[] = [];
  private add(kind: Seen["kind"], c: Collision): void {
    this.seen.push({ kind, other: c.node.id, body: c.body, nx: c.normal.x, ny: c.normal.y, px: c.point.x, py: c.point.y });
  }
  onCollisionEnter(c: Collision): void {
    this.add("ce", c);
  }
  onCollisionExit(c: Collision): void {
    this.add("cx", c);
  }
  onTriggerEnter(c: Collision): void {
    this.add("te", c);
  }
  onTriggerExit(c: Collision): void {
    this.add("tx", c);
  }
}

const seenOf = (scene: Parameters<typeof comp>[0], id: string): Seen[] => comp(scene, id, Recorder).seen;

const BOX = (id: string, x: number, y: number, extra = "", collider = "BoxCollider { width: 10  height: 10 }"): string =>
  `  rect ${id} at ${x},${y} size 10x10 fill=k {\n    RigidBody { ${extra} }\n    ${collider}\n    Recorder { }\n  }`;

describe("collision events", () => {
  it("a box landing on the floor: enter for both, with a normal pointing away from the other node and a contact point", async () => {
    const floor = FLOOR.replace("BoxCollider { width: 96  height: 10 }", "BoxCollider { width: 96  height: 10 }\n    Recorder { }");
    const { scene } = await loadPhysics(arena(`${floor}\n${BOX("a", 10, 30)}`), {}, { Recorder });
    run(scene, 90);
    const a = seenOf(scene, "a");
    const f = seenOf(scene, "floor");
    expect(a.map((s) => s.kind)).toEqual(["ce"]);
    expect(a[0]!.other).toBe("floor");
    expect(a[0]!.nx).toBeCloseTo(0, 5);
    expect(a[0]!.ny).toBeCloseTo(-1, 5); // up, away from the floor
    expect(a[0]!.py).toBeCloseTo(54, 0);
    expect(a[0]!.px).toBeGreaterThan(9);
    expect(a[0]!.px).toBeLessThan(21);
    expect(a[0]!.body).toBe(comp(scene, "floor", RigidBody));
    expect(f.map((s) => s.kind)).toEqual(["ce"]);
    expect(f[0]!.other).toBe("a");
    expect(f[0]!.ny).toBeCloseTo(1, 5); // down, away from the box
    expect(f[0]!.body).toBe(comp(scene, "a", RigidBody));
  });

  it("the other participant has no rigid body: its body is the shared static body", async () => {
    const wall = `  rect wall at 0,54 size 96x10 fill=s {\n    BoxCollider { width: 96  height: 10 }\n  }`;
    const { scene } = await loadPhysics(arena(`${wall}\n${BOX("a", 10, 30)}`), {}, { Recorder });
    run(scene, 90);
    expect(seenOf(scene, "a")[0]!.body).toBe(STATIC_BODY);
  });

  it("leaving a contact sends exit events, with a zero normal", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR.replace("BoxCollider { width: 96  height: 10 }", "BoxCollider { width: 96  height: 10 }\n    Recorder { }")}\n${BOX("a", 10, 30)}`), {}, { Recorder });
    run(scene, 90);
    comp(scene, "a", RigidBody).teleport(10, 0);
    run(scene, 2);
    const a = seenOf(scene, "a");
    expect(a.map((s) => s.kind)).toEqual(["ce", "cx"]);
    expect(a[1]!.other).toBe("floor");
    expect([a[1]!.nx, a[1]!.ny]).toEqual([0, 0]);
  });

  it("events arrive after the step and before update, in the same frame", async () => {
    const order: string[] = [];
    class Probe extends Component {
      update(): void {
        order.push("update");
      }
      onCollisionEnter(): void {
        order.push("enter");
      }
    }
    const { scene } = await loadPhysics(
      arena(`${FLOOR}\n  rect a at 10,43 size 10x10 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 10 }\n    Probe { }\n  }`),
      {},
      { Probe },
    );
    for (let i = 0; i < 6 && !order.includes("enter"); i++) run(scene, 1);
    expect(order.slice(order.indexOf("enter") - 1, order.indexOf("enter") + 2)).toEqual(["update", "enter", "update"]);
  });

  it("a sensor sends trigger events, never collision events, and both nodes hear them", async () => {
    const zone = `  rect zone at 40,20 size 10x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 10  height: 10  sensor: true }\n    Recorder { }\n  }`;
    const { scene } = await loadPhysics(arena(`${zone}\n${BOX("a", 10, 20, "gravityScale: 0")}`, "physics { gravity 0,0 }"), {}, { Recorder });
    comp(scene, "a", RigidBody).velocity.x = 40;
    run(scene, 150);
    const z = seenOf(scene, "zone");
    const a = seenOf(scene, "a");
    expect(z.map((s) => s.kind)).toEqual(["te", "tx"]);
    expect(a.map((s) => s.kind)).toEqual(["te", "tx"]);
    expect(z[0]!.other).toBe("a");
    // A trigger touches nowhere: no normal, and the point is where one of the two nodes is (the same for both).
    expect([z[0]!.nx, z[0]!.ny]).toEqual([0, 0]);
    expect([a[0]!.nx, a[0]!.ny]).toEqual([0, 0]);
    expect(z[0]!.px).toBe(a[0]!.px);
    expect(z[0]!.px).toBeGreaterThan(29);
    expect(z[0]!.px).toBeLessThanOrEqual(40);
    expect(z[0]!.py).toBe(20);
  });

  it("a collider on a child node also notifies the body's node", async () => {
    const src = arena(`${FLOOR.replace("BoxCollider { width: 96  height: 10 }", "BoxCollider { width: 96  height: 10 }\n    Recorder { }")}
  rect hero at 10,30 size 10x10 fill=k {
    RigidBody { }
    Recorder { }
    rect feet at 0,0 size 10x10 fill=k {
      BoxCollider { width: 10  height: 10 }
    }
  }`);
    const { scene } = await loadPhysics(src, {}, { Recorder });
    run(scene, 90);
    expect(seenOf(scene, "hero").map((s) => s.kind)).toEqual(["ce"]);
    expect(seenOf(scene, "hero")[0]!.other).toBe("floor");
    expect(seenOf(scene, "floor")[0]!.other).toBe("feet");
  });

  it("destroying a node sends the exit to the node that stays", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR.replace("BoxCollider { width: 96  height: 10 }", "BoxCollider { width: 96  height: 10 }\n    Recorder { }")}\n${BOX("a", 10, 30)}`), {}, { Recorder });
    run(scene, 90);
    scene.find("a")!.destroy();
    run(scene, 3);
    expect(seenOf(scene, "floor").map((s) => s.kind)).toEqual(["ce", "cx"]);
    expect(scene.diagnostics).toEqual([]);
  });
});

describe("property: enter and exit pair up", () => {
  const arbWorld = fc.record({
    bodies: fc.array(
      fc.record({
        x: fc.integer({ min: 0, max: 80 }),
        y: fc.integer({ min: 0, max: 50 }),
        vx: fc.integer({ min: -80, max: 80 }),
        vy: fc.integer({ min: -80, max: 80 }),
        size: fc.integer({ min: 4, max: 14 }),
        sensor: fc.boolean(),
        circle: fc.boolean(),
        kind: fc.constantFrom("dynamic", "kinematic", "fixed"),
      }),
      { minLength: 2, maxLength: 8 },
    ),
    frames: fc.integer({ min: 20, max: 90 }),
    removeAt: fc.array(fc.integer({ min: 0, max: 80 }), { maxLength: 4 }),
  });

  it("per ordered pair of live nodes, enters minus exits is always 0 or 1 and is 0 once everything is apart", async () => {
    let events = 0;
    await fc.assert(
      fc.asyncProperty(arbWorld, async (w) => {
        const tally = new Map<string, number>();
        const bump = (self: string, other: string, d: number): void => {
          events++;
          const key = `${self}>${other}`;
          const n = (tally.get(key) ?? 0) + d;
          tally.set(key, n);
          if (n < 0 || n > 1) throw new Error(`pair ${key} is at ${n}`);
        };
        class Tally extends Component {
          onCollisionEnter(c: Collision): void {
            bump(this.node.id, c.node.id, 1);
          }
          onCollisionExit(c: Collision): void {
            bump(this.node.id, c.node.id, -1);
          }
          onTriggerEnter(c: Collision): void {
            bump(this.node.id, c.node.id, 1);
          }
          onTriggerExit(c: Collision): void {
            bump(this.node.id, c.node.id, -1);
          }
        }
        const nodes = w.bodies
          .map(
            (b, i) =>
              `  rect n${i} at ${b.x},${b.y} size 10x10 fill=k {\n    RigidBody { body: ${b.kind}  gravityScale: 0 }\n    ${
                b.circle ? `CircleCollider { radius: ${Math.max(1, b.size >> 1)}  sensor: ${b.sensor} }` : `BoxCollider { width: ${b.size}  height: ${b.size}  sensor: ${b.sensor} }`
              }\n    Tally { }\n  }`,
          )
          .join("\n");
        const { scene } = await loadPhysics(arena(nodes, "physics { gravity 0,0 }"), {}, { Tally });
        w.bodies.forEach((b, i) => {
          comp(scene, `n${i}`, RigidBody).velocity.x = b.vx;
          comp(scene, `n${i}`, RigidBody).velocity.y = b.vy;
        });
        for (let f = 0; f < w.frames; f++) {
          for (const at of w.removeAt) if (at === f) scene.find(`n${at % w.bodies.length}`)?.destroy();
          run(scene, 1);
        }
        // Park the survivors far apart (kinematic and fixed ones too), then let the last events drain.
        let k = 0;
        for (const n of scene.nodes) {
          if (n === null || !n.id.startsWith("n") || n.destroying) continue;
          n.x = 1000 + k * 100;
          n.y = 1000;
          const body = n.get(RigidBody);
          if (body !== null) {
            body.velocity.x = 0;
            body.velocity.y = 0;
          }
          k++;
        }
        run(scene, 4);
        for (const [key, n] of tally) {
          const [self] = key.split(">");
          // Destroyed nodes stop listening, so only the survivors' tallies must settle.
          const node = scene.find(self!);
          if (node !== null && node.activeInHierarchy) expect(n, key).toBe(0);
        }
        expect(scene.diagnostics.filter((d) => d.code === "core/script-error")).toEqual([]);
      }),
      { numRuns: 60 },
    );
    // The scenes are crowded enough that the property is about something.
    expect(events).toBeGreaterThan(100);
  });
});
