import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { valuesEqual, type ComponentSchema, type FieldSchema, type FieldType, type Value } from "@griddle/lang";
import { Component, ComponentRegistry, Scene, diffSchemas, field, hotReload, migrateValues, serializeComponent } from "./index";
import { schemaWithValues } from "./test-arbitraries";
import { addNode, loadSource, run } from "./test-support";

const log: string[] = [];

class V1 extends Component {
  @field({ min: 0 }) speed = 48;
  @field() jump = 120;
  @field() label = "a";
  @field() old = 3;
  update() {
    log.push("v1.update");
  }
  onDestroy() {
    log.push("v1.onDestroy");
  }
}

class V2 extends Component {
  @field({ min: 0 }) speed = 50;
  @field() jump = 100;
  @field() label2 = "z";
  @field({ type: "text" }) old = "str";
  start() {
    log.push("v2.start");
  }
  update() {
    log.push("v2.update");
  }
  awake() {
    log.push("v2.awake");
  }
}

function setup() {
  const registry = new ComponentRegistry();
  registry.registerModule({ Mover: V1 });
  const scene = new Scene({ registry });
  return { registry, scene };
}

describe("hot reload (R3.5, R5.1)", () => {
  it("keeps matching field values, defaults new ones, and moves removed ones to __extra", () => {
    const { scene, registry } = setup();
    const n = addNode(scene, "a");
    const c = n.addComponent(V1, { speed: 80, jump: 7, label: "keep me", old: 9 })!;
    run(scene, 1);
    const result = hotReload(scene, "Mover", V2);
    expect(result.replaced).toBe(1);
    expect(result.diff).toEqual({ kept: ["speed", "jump"], added: ["label2"], removed: ["label"], retyped: ["old"] });
    const fresh = n.get(V2)! as unknown as Record<string, unknown>;
    expect(n.components).toHaveLength(1);
    expect(n.get(V1)).toBeNull();
    expect(fresh.speed).toBe(80);
    expect(fresh.jump).toBe(7);
    expect(fresh.label2).toBe("z");
    expect(fresh.old).toBe("str");
    expect((fresh as unknown as Component).__extra).toEqual([{ key: "label", value: { t: "str", v: "keep me" } }]);
    expect(registry.get("Mover")!.ctor).toBe(V2);
    expect(c.__dead).toBe(true);
  });

  it("fires onDestroy on the old instance and awake, then start on the new one, and runs the new code", () => {
    const { scene } = setup();
    const n = addNode(scene, "a");
    n.addComponent(V1);
    run(scene, 1);
    log.length = 0;
    hotReload(scene, "Mover", V2);
    expect(log).toEqual(["v1.onDestroy", "v2.awake"]);
    run(scene, 2);
    expect(log.filter((l) => l === "v2.start")).toHaveLength(1);
    expect(log.filter((l) => l === "v2.update")).toHaveLength(2);
    expect(log.filter((l) => l === "v1.update")).toHaveLength(0);
  });

  it("keeps the enabled state, the node position and the execution order", () => {
    const { scene, registry } = setup();
    class Other extends Component {
      update() {
        log.push("other.update");
      }
    }
    registry.registerModule({ Other });
    const n = addNode(scene, "a");
    n.addComponent(V1);
    n.addComponent(Other);
    const off = addNode(scene, "b").addComponent(V1)!;
    off.enabled = false;
    run(scene, 1);
    hotReload(scene, "Mover", V2);
    expect(n.components.map((c) => c.__info.name)).toEqual(["Mover", "Other"]);
    expect(scene.find("b")!.get(V2)!.enabled).toBe(false);
    log.length = 0;
    run(scene, 2);
    expect(log.filter((l) => l.endsWith(".update")).slice(0, 2)).toEqual(["v2.update", "other.update"]);
  });

  it("serializes the new schema's fields and the carried extras, and rolling back restores removed fields", () => {
    const { scene } = setup();
    const n = addNode(scene, "a");
    n.addComponent(V1, { label: "mine", jump: 5 });
    hotReload(scene, "Mover", V2);
    const out = serializeComponent(n.get(V2)!);
    // speed kept its old default (48), which differs from the new default (50), so it is written.
    expect(out.fields.map((f) => [f.key, f.value])).toEqual([
      ["speed", { t: "num", v: 48 }],
      ["jump", { t: "num", v: 5 }],
      ["label", { t: "str", v: "mine" }],
    ]);
    // Back to the first version: the removed field returns with its value.
    hotReload(scene, "Mover", V1);
    const back = n.get(V1)! as unknown as Record<string, unknown>;
    expect(back.label).toBe("mine");
    expect(back.jump).toBe(5);
    expect((n.get(V1) as Component).__extra).toEqual([]);
  });

  it("replaces components on pooled prefab instances, and the template follows the new schema", () => {
    const registry = new ComponentRegistry();
    registry.registerModule({ Mover: V1 });
    const { scene } = loadSource(`griddle 1\nartboard A 8x8 { group g }\nprefab P: p { Mover { speed: 33  label: "x" } }\n`, registry);
    const prefab = scene.prefabs.get("P")!;
    const live = prefab.spawn();
    const pooled = prefab.spawn();
    pooled.destroy();
    scene.advance(1 / 60);
    expect(prefab.pool).toEqual([pooled]);
    const r = hotReload(scene, "Mover", V2);
    expect(r.replaced).toBe(2);
    expect(live.get(V2)).not.toBeNull();
    expect(pooled.get(V2)).not.toBeNull();
    const reused = prefab.spawn();
    expect(reused).toBe(pooled);
    expect(reused.get(V2)!.speed).toBe(33);
    expect((reused.get(V2) as Component).__extra).toEqual([{ key: "label", value: { t: "str", v: "x" } }]);
    expect(reused.get(V2)!.label2).toBe("z");
  });
  it("does nothing when the new class cannot be constructed, and reports why", () => {
    const { scene } = setup();
    class Broken extends Component {
      @field() n = (() => {
        throw new Error("syntax in initializer");
      })();
    }
    const n = addNode(scene, "a");
    n.addComponent(V1);
    const r = hotReload(scene, "Mover", Broken);
    expect(r.replaced).toBe(0);
    expect(r.diagnostics[0]!.message).toContain("syntax in initializer");
    expect(n.get(V1)).not.toBeNull();
    expect(scene.registry.get("Mover")!.ctor).toBe(V1);
  });

  it("applies live field edits on the next frame without restarting (R3.5)", () => {
    const { scene } = setup();
    const n = addNode(scene, "a");
    const c = n.addComponent(V1)!;
    run(scene, 2);
    log.length = 0;
    scene.setField(c, "speed", { t: "num", v: 200 });
    expect((c as unknown as { speed: number }).speed).toBe(48); // not yet
    scene.advance(1 / 60);
    expect((c as unknown as { speed: number }).speed).toBe(200);
    expect(log).toEqual(["v1.update"]); // still running, never restarted
    expect(c.__started).toBe(true);
    scene.setField(c, "nope", { t: "num", v: 1 });
    scene.advance(1 / 60);
    expect(scene.diagnostics).toEqual([]);
  });

  it("refresh applies pending field edits at once without advancing time (a paused editor scene)", () => {
    const { scene } = setup();
    const n = addNode(scene, "a");
    const c = n.addComponent(V1)!;
    run(scene, 2);
    log.length = 0;
    const frame = scene.time.frame;
    const now = scene.time.now;
    scene.setField(c, "speed", { t: "num", v: 77 });
    scene.refresh();
    expect((c as unknown as { speed: number }).speed).toBe(77);
    expect(scene.time.frame).toBe(frame);
    expect(scene.time.now).toBe(now);
    expect(log).toEqual([]); // no update hook ran
  });
});

describe("schema diff", () => {
  const f = (key: string, type: FieldType): FieldSchema => ({ key, type, default: { t: "num", v: 0 } });
  const schema = (...fields: FieldSchema[]): ComponentSchema => ({ type: "X", category: "Scripts", fields, source: "builtin" });

  it("classifies kept, added, removed and retyped keys", () => {
    expect(diffSchemas(schema(f("a", "number"), f("b", "number"), f("c", "bool")), schema(f("a", "number"), f("b", "text"), f("d", "int")))).toEqual({
      kept: ["a"],
      added: ["d"],
      removed: ["c"],
      retyped: ["b"],
    });
  });
});

describe("migration property (R5.1)", () => {
  const otherType = (t: FieldType): FieldType => (t === "bool" ? "text" : "bool");

  it("keeps every matching field, defaults the rest, and a round trip restores removed fields", () => {
    fc.assert(
      fc.property(
        schemaWithValues,
        fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 8, maxLength: 8 }),
        fc.integer({ min: 0, max: 3 }),
        (old, plan, addCount) => {
          const before = old.schema;
          const fields: FieldSchema[] = [];
          const dropped: number[] = [];
          before.fields.forEach((fs, i) => {
            const action = plan[i % plan.length]!;
            if (action === 0) fields.push(fs);
            else if (action === 1) dropped.push(i);
            else {
              fields.push({ key: fs.key, type: otherType(fs.type), default: { t: "bool", v: false } });
              dropped.push(-1 - i); // retyped
            }
          });
          const added: FieldSchema[] = [];
          for (let k = 0; k < addCount; k++) added.push({ key: `added${k}`, type: "number", default: { t: "num", v: k } });
          const after: ComponentSchema = { ...before, fields: [...fields, ...added] };

          const { values, extra } = migrateValues(before, old.values, after);
          expect(values).toHaveLength(after.fields.length);
          after.fields.forEach((fs, i) => {
            const j = before.fields.findIndex((b) => b.key === fs.key && b.type === fs.type);
            if (j >= 0) expect(valuesEqual(values[i]!, old.values[j]!)).toBe(true);
            else expect(valuesEqual(values[i]!, fs.default)).toBe(true);
          });
          // Exactly the removed keys that held a non-default value are carried.
          const removedKeys = before.fields.filter((fs, i) => !after.fields.some((a) => a.key === fs.key) && !valuesEqual(old.values[i]!, fs.default)).map((fs) => fs.key);
          expect(extra.map((e) => e.key).sort()).toEqual(removedKeys.sort());

          // Roll back: removed fields come back with their values; kept ones are unchanged.
          const back = migrateValues(
            after,
            values,
            before,
            extra,
          );
          before.fields.forEach((fs, i) => {
            const retyped = after.fields.some((a) => a.key === fs.key && a.type !== fs.type);
            if (!retyped) expect(valuesEqual(back.values[i]!, old.values[i]!), `${fs.key} after rollback`).toBe(true);
          });
        },
      ),
      { numRuns: 300 },
    );
  });

  it("coerces a kept value into the new min and max", () => {
    const before: ComponentSchema = { type: "X", category: "c", source: "builtin", fields: [{ key: "n", type: "number", default: { t: "num", v: 0 } }] };
    const after: ComponentSchema = { ...before, fields: [{ key: "n", type: "number", default: { t: "num", v: 0 }, max: 10 }] };
    const v: Value[] = [{ t: "num", v: 50 }];
    expect(migrateValues(before, v, after).values).toEqual([{ t: "num", v: 10 }]);
  });

});
