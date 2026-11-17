import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Component, LIST, field, type Scene, type SceneNode } from "./index";
import { addNode, newScene } from "./test-support";

const trace: { fixed: number[]; update: number[]; late: number[] } = { fixed: [], update: [], late: [] };

class Base extends Component {
  @field({ type: "int" }) uid = 0;
}
class OnlyUpdate extends Base {
  update() {
    trace.update.push(this.uid);
  }
}
class OnlyFixed extends Base {
  fixedUpdate() {
    trace.fixed.push(this.uid);
  }
}
class OnlyLate extends Base {
  lateUpdate() {
    trace.late.push(this.uid);
  }
}
class All extends Base {
  fixedUpdate() {
    trace.fixed.push(this.uid);
  }
  update() {
    trace.update.push(this.uid);
  }
  lateUpdate() {
    trace.late.push(this.uid);
  }
}
class Nothing extends Base {}

const CLASSES = [OnlyUpdate, OnlyFixed, OnlyLate, All, Nothing];
const REG = { OnlyUpdate, OnlyFixed, OnlyLate, All, Nothing };

type Op =
  | { op: "node"; parent: number }
  | { op: "add"; node: number; cls: number }
  | { op: "destroyNode"; node: number }
  | { op: "toggle"; comp: number }
  | { op: "remove"; comp: number }
  | { op: "active"; node: number; value: boolean }
  | { op: "frame" };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ op: fc.constant("node" as const), parent: fc.nat(30) }) },
  { weight: 5, arbitrary: fc.record({ op: fc.constant("add" as const), node: fc.nat(30), cls: fc.nat(CLASSES.length - 1) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("destroyNode" as const), node: fc.nat(30) }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("toggle" as const), comp: fc.nat(60) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("remove" as const), comp: fc.nat(60) }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("active" as const), node: fc.nat(30), value: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant("frame" as const) }) },
);

function liveNodes(scene: Scene): SceneNode[] {
  return scene.nodes.filter((n): n is SceneNode => n !== null && n !== scene.root && n !== scene.camera);
}

function activeInTree(n: SceneNode): boolean {
  for (let p: SceneNode | null = n; p !== null; p = p.parent) if (!p.active) return false;
  return true;
}

function live(scene: Scene, list: number): number[] {
  return scene.dispatcher.lists[list]!.filter((c) => c.__live && !c.__dead).map((c) => (c as Base).uid);
}

/** Recomputes what must run from scratch: enabled, on an active node, in registration order. */
function naive(scene: Scene, hook: "fixedUpdate" | "update" | "lateUpdate"): number[] {
  const all: Component[] = [];
  for (const n of scene.nodes) if (n !== null) for (const c of n.components) all.push(c);
  return all
    .filter((c) => c.enabled && activeInTree(c.node) && typeof (c as unknown as Record<string, unknown>)[hook] === "function")
    .sort((a, b) => a.__order - b.__order)
    .map((c) => (c as Base).uid);
}

describe("dispatcher consistency (R1.1, R2.1)", () => {
  it("equals a naive recompute after any sequence of spawn, destroy and enable operations", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        const scene = newScene(REG);
        let uid = 0;
        let counter = 0;
        const check = () => {
          expect(live(scene, LIST.update)).toEqual(naive(scene, "update"));
          expect(live(scene, LIST.fixed)).toEqual(naive(scene, "fixedUpdate"));
          expect(live(scene, LIST.late)).toEqual(naive(scene, "lateUpdate"));
        };
        for (const o of ops) {
          const nodes = liveNodes(scene);
          const comps = nodes.flatMap((n) => n.components);
          switch (o.op) {
            case "node":
              addNode(scene, `n${counter++}`, nodes.length === 0 ? scene.root : nodes[o.parent % nodes.length]!);
              break;
            case "add":
              if (nodes.length > 0) nodes[o.node % nodes.length]!.addComponent(CLASSES[o.cls]!, { uid: uid++ });
              break;
            case "destroyNode":
              if (nodes.length > 0) nodes[o.node % nodes.length]!.destroy();
              break;
            case "toggle":
              if (comps.length > 0) {
                const c = comps[o.comp % comps.length]!;
                c.enabled = !c.enabled;
              }
              break;
            case "remove":
              if (comps.length > 0) {
                const c = comps[o.comp % comps.length]!;
                c.node.removeComponent(c);
              }
              break;
            case "active":
              if (nodes.length > 0) nodes[o.node % nodes.length]!.active = o.value;
              break;
            case "frame":
              scene.advance(1 / 60);
              break;
          }
          check();
        }
        scene.advance(1 / 60);
        scene.advance(1 / 60);
        check();
      }),
      { numRuns: 200 },
    );
  });

  it("what runs in a frame is exactly the naive set, in order", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        const scene = newScene(REG);
        let uid = 0;
        let counter = 0;
        const apply = (o: Op) => {
          const nodes = liveNodes(scene);
          const comps = nodes.flatMap((n) => n.components);
          if (o.op === "node") addNode(scene, `n${counter++}`, nodes.length === 0 ? scene.root : nodes[o.parent % nodes.length]!);
          else if (o.op === "add" && nodes.length > 0) nodes[o.node % nodes.length]!.addComponent(CLASSES[o.cls]!, { uid: uid++ });
          else if (o.op === "destroyNode" && nodes.length > 0) nodes[o.node % nodes.length]!.destroy();
          else if (o.op === "toggle" && comps.length > 0) comps[o.comp % comps.length]!.enabled = !comps[o.comp % comps.length]!.enabled;
          else if (o.op === "remove" && comps.length > 0) comps[o.comp % comps.length]!.node.removeComponent(comps[o.comp % comps.length]!);
          else if (o.op === "active" && nodes.length > 0) nodes[o.node % nodes.length]!.active = o.value;
        };
        for (const o of ops) {
          apply(o);
          // Components added since the last frame have not started: they skip the frame they were added in.
          scene.advance(1 / 60);
          trace.fixed.length = trace.update.length = trace.late.length = 0;
          const expectedUpdate = naive(scene, "update");
          const expectedLate = naive(scene, "lateUpdate");
          scene.advance(1 / 60);
          expect(trace.update).toEqual(expectedUpdate);
          expect(trace.late).toEqual(expectedLate);
          const fixed = naive(scene, "fixedUpdate");
          expect(trace.fixed.length % Math.max(1, fixed.length)).toBe(0);
          if (fixed.length > 0) expect(trace.fixed.slice(0, fixed.length)).toEqual(fixed);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("compacts retired entries without reordering the rest", () => {
    const scene = newScene(REG);
    const keep: Component[] = [];
    for (let i = 0; i < 100; i++) {
      const n = addNode(scene, `n${i}`);
      const c = n.addComponent(OnlyUpdate, { uid: i })!;
      if (i % 3 === 0) keep.push(c);
      else n.destroy();
    }
    scene.advance(1 / 60);
    scene.advance(1 / 60);
    expect(scene.dispatcher.lists[LIST.update]).toEqual(keep);
  });

  it("keeps a re-enabled component in its original place", () => {
    const scene = newScene(REG);
    const comps = [0, 1, 2].map((i) => addNode(scene, `n${i}`).addComponent(OnlyUpdate, { uid: i })!);
    comps[0]!.enabled = false;
    scene.advance(1 / 60);
    comps[0]!.enabled = true;
    trace.update.length = 0;
    scene.advance(1 / 60);
    scene.advance(1 / 60);
    expect(trace.update.slice(-3)).toEqual([0, 1, 2]);
  });
});
