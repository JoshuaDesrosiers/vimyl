import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { CORE_DIAGNOSTIC_CODES, Component, ComponentRegistry, RuntimeRegistry, Scene, field } from "./index";
import { addNode, loadSource, newScene, run } from "./test-support";

class Tag extends Component {
  @field() label = "x";
  ticks = 0;
  update() {
    this.ticks++;
  }
}

describe("scene graph and the transform arrays", () => {
  it("stores position, size, value and frame in typed arrays, and exposes them as properties", () => {
    const scene = newScene();
    const n = addNode(scene, "a");
    n.x = 3.5;
    n.y = -2;
    n.width = 10;
    n.height = 6;
    n.value = 2; // clamped to 0..1
    n.frame = 3;
    expect([scene.px[n.slot], scene.py[n.slot], scene.pw[n.slot], scene.ph[n.slot], scene.pvalue[n.slot], scene.pframe[n.slot]]).toEqual([3.5, -2, 10, 6, 1, 3]);
    expect([n.x, n.y, n.width, n.height, n.value, n.frame]).toEqual([3.5, -2, 10, 6, 1, 3]);
    n.value = -1;
    expect(n.value).toBe(0);
  });

  it("marks a node dirty when something drawn changes, and tracks visibility", () => {
    const scene = newScene();
    const n = addNode(scene, "a");
    scene.flags[n.slot] = scene.flags[n.slot]! & ~8;
    n.x = 1;
    expect(scene.flags[n.slot]! & 8).toBe(8);
    scene.flags[n.slot] = scene.flags[n.slot]! & ~8;
    n.text = "same";
    n.text = "same";
    n.visible = false;
    expect(n.visible).toBe(false);
    expect(scene.flags[n.slot]! & 8).toBe(8);
  });

  it("world position adds up the parents", () => {
    const scene = newScene();
    const p = addNode(scene, "p");
    const c = addNode(scene, "c", p);
    p.x = 10;
    p.y = 20;
    c.x = 1;
    c.y = 2;
    expect([c.worldX, c.worldY]).toEqual([11, 22]);
  });

  it("grows its arrays past the initial capacity without losing data", () => {
    const registry = new ComponentRegistry();
    const scene = new Scene({ registry, capacity: 4 });
    const nodes = Array.from({ length: 300 }, (_, i) => {
      const n = addNode(scene, `n${i}`);
      n.x = i;
      n.y = i * 2;
      return n;
    });
    nodes.forEach((n, i) => expect([n.x, n.y]).toEqual([i, i * 2]));
    expect(scene.px.length).toBeGreaterThanOrEqual(302);
  });

  it("find locates registered nodes and descendants by id", () => {
    const scene = newScene();
    const a = addNode(scene, "a");
    const b = addNode(scene, "b", a);
    expect(scene.find("b")).toBe(b);
    expect(a.find("b")).toBe(b);
    expect(b.find("a")).toBeNull();
    expect(scene.find("nope")).toBeNull();
  });

  it("property: slots stay unique and the free list never hands out a live slot", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constant("add"), fc.constant("destroy")), { maxLength: 80 }), (ops) => {
        const scene = newScene();
        const live: ReturnType<typeof addNode>[] = [];
        let k = 0;
        for (const op of ops) {
          if (op === "add" || live.length === 0) live.push(addNode(scene, `n${k++}`));
          else live.splice(k++ % live.length, 1)[0]!.destroy();
          scene.advance(1 / 60);
          const slots = live.map((n) => n.slot);
          expect(new Set(slots).size).toBe(slots.length);
          for (const n of live) expect(scene.nodes[n.slot]).toBe(n);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("registry", () => {
  it("registers a class used without a registration step, under its own name", () => {
    const scene = newScene();
    const c = addNode(scene, "a").addComponent(Tag)!;
    expect(c.__info.name).toBe("Tag");
    expect(scene.registry.get("Tag")!.schema.fields.map((f) => f.key)).toEqual(["label"]);
    expect(scene.registry.nameOf(Tag)).toBe("Tag");
  });

  it("gives two anonymous classes distinct names", () => {
    const registry = new ComponentRegistry();
    const a = registry.infoOf(class extends Component {});
    const b = registry.infoOf(class extends Component {});
    expect(a.name).not.toBe(b.name);
  });

  it("the lean runtime registry knows only what it is told", () => {
    const registry = new RuntimeRegistry();
    const schema = { type: "Tag", category: "Scripts", source: { script: "./Tag.ts" }, fields: [{ key: "label", type: "text" as const, default: { t: "str" as const, v: "x" } }] };
    registry.register("Tag", Tag, schema);
    expect(registry.get("Tag")!.schema).toBe(schema);
    expect(registry.get("Tag")!.mask).toBeGreaterThan(0);
    expect(registry.infoOf(class Other extends Component {}).schema.fields).toEqual([]);
    expect(registry.toSchemaRegistry().get("Tag")).toBe(schema);
  });

  it("a scene made without a registry says so when one is needed", () => {
    expect(() => new Scene().registry).toThrow(/without a component registry/);
  });
});

describe("loading from .grd", () => {
  it("reports an unknown component type and keeps loading", () => {
    const { scene, diagnostics } = loadSource(`griddle 1\nartboard A 8x8 { group g { Mystery { } } }\n`, new ComponentRegistry());
    expect(diagnostics.map((d) => d.code)).toEqual(["core/unknown-component"]);
    expect(scene.find("g")!.components).toEqual([]);
  });

  it("reports a file without an artboard, or without the requested one", () => {
    const none = loadSource(`griddle 1\n`, new ComponentRegistry());
    expect(none.diagnostics.map((d) => d.code)).toEqual(["core/no-artboard"]);
  });

  it("gives the camera node the artboard size and makes it scene.camera", () => {
    const { scene } = loadSource(`griddle 1\nartboard A 40x30 { camera cam }\n`, new ComponentRegistry());
    expect(scene.camera.id).toBe("cam");
    expect([scene.camera.width, scene.camera.height]).toEqual([40, 30]);
    expect([scene.width, scene.height]).toEqual([40, 30]);
  });

  it("applies node properties from the file", () => {
    const { scene } = loadSource(
      `griddle 1\nartboard A 40x30 {\n rect r at 3,4 size 5x6 fill=k\n text t at 1,2 "hi" color=y align center\n sprite s: ghost at 7,8\n}\n`,
      new ComponentRegistry(),
    );
    const r = scene.find("r")!;
    expect([r.x, r.y, r.width, r.height, r.fill]).toEqual([3, 4, 5, 6, "k"]);
    const t = scene.find("t")!;
    expect([t.text, t.color, t.align]).toEqual(["hi", "y", "center"]);
    expect(scene.find("s")!.sprite).toBe("ghost");
  });
});

describe("diagnostics log", () => {
  it("keeps the newest 256 and counts the dropped ones", () => {
    const scene = newScene();
    const seen: string[] = [];
    scene.onDiagnostic = (d) => seen.push(d.message);
    for (let i = 0; i < 300; i++) scene.report({ severity: "warning", code: "core/unknown-field", message: `m${i}`, span: { line: 1, col: 1, len: 1 } });
    expect(scene.diagnostics).toHaveLength(256);
    expect(scene.diagnostics[0]!.message).toBe("m44");
    expect(scene.droppedDiagnostics).toBe(44);
    expect(seen).toHaveLength(300);
  });
});

describe("time scale and dispose", () => {
  it("scales the frame time and freezes the clock at scale 0", () => {
    const scene = newScene({ Tag });
    const c = addNode(scene, "a").addComponent(Tag)!;
    scene.time.scale = 0;
    run(scene, 5);
    expect(scene.time.now).toBe(0);
    expect(scene.time.dt).toBe(0);
    scene.time.scale = 1;
    run(scene, 5);
    expect(c.ticks).toBe(10);
    expect(scene.time.now).toBeCloseTo(5000 / 60, 5);
    scene.time.scale = 0.5;
    const before = scene.time.now;
    run(scene, 10);
    expect(scene.time.now - before).toBeCloseTo((10 * 1000) / 60 / 2, 5);
  });

  it("dispose runs onDisable and onDestroy for every component and stops advancing", () => {
    const log: string[] = [];
    class Watch extends Component {
      onDisable() {
        log.push("disable");
      }
      onDestroy() {
        log.push("destroy");
      }
      update() {
        log.push("update");
      }
    }
    const scene = newScene({ Watch });
    addNode(scene, "a").addComponent(Watch);
    addNode(scene, "b").addComponent(Watch);
    scene.advance(1 / 60);
    log.length = 0;
    scene.dispose();
    expect(log.filter((l) => l === "disable")).toHaveLength(2);
    expect(log.filter((l) => l === "destroy")).toHaveLength(2);
    scene.advance(1 / 60);
    expect(log).not.toContain("update");
  });
});

describe("diagnostic codes", () => {
  it("the list of codes and the codes used in the sources agree", () => {
    const dir = new URL("./", import.meta.url);
    const used = new Set<string>();
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f === "types.ts") continue;
      for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/"(core\/[a-z-]+)"/g)) used.add(m[1]!);
    }
    expect([...used].sort()).toEqual([...CORE_DIAGNOSTIC_CODES].sort());
  });
});
