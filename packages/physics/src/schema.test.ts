/**
 * The physics components are ordinary components: their `@field`s extract to the schemas in
 * `@griddle/lang`'s `BUILTIN_SCHEMAS`, register in a registry, validate in `.grd` files, and
 * survive serialize -> `.grd` -> parse -> deserialize.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, RuntimeRegistry, Scene, deserializeComponent, extractModule, liveFromValue, serializeComponent, type CoreDiagnostic } from "@griddle/core";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, print, validate, valuesEqual, type Value } from "@griddle/lang";
import { valueOfField } from "../../core/src/test-arbitraries";
import { addNode, fileWithComponent } from "../../core/src/test-support";
import { PHYSICS_DIAGNOSTIC_CODES } from "./index";
import { physicsComponents, registerPhysics } from "./register";
import { PHYSICS_COMPONENTS } from "./uses";
import { arena, loadPhysics, physicsRegistry, run } from "./test-support";

const BUILTIN_PHYSICS = BUILTIN_SCHEMAS.filter((s) => s.category === "Physics");

describe("schemas", () => {
  it("extracted from the real classes they equal BUILTIN_SCHEMAS, field for field", () => {
    const { classes, diagnostics } = extractModule(physicsComponents, { source: "builtin" });
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(classes.map((c) => c.name).sort()).toEqual([...PHYSICS_COMPONENTS].sort());
    for (const c of classes) {
      const expected = BUILTIN_SCHEMAS.find((s) => s.type === c.name);
      expect(expected, `${c.name} is missing from BUILTIN_SCHEMAS`).toBeDefined();
      expect(c.schema).toEqual(expected);
    }
  });

  it("every Physics entry of BUILTIN_SCHEMAS has a class, and the names list is the same set", () => {
    expect(BUILTIN_PHYSICS.map((s) => s.type).sort()).toEqual([...PHYSICS_COMPONENTS].sort());
    expect(Object.keys(physicsComponents).sort()).toEqual([...PHYSICS_COMPONENTS].sort());
  });

  it("the shared bases are not components of the package", () => {
    expect(Object.keys(physicsComponents)).not.toContain("ColliderBase");
    expect(Object.keys(physicsComponents)).not.toContain("JointBase");
    expect(Object.keys(physicsComponents)).not.toContain("PhysicsPart");
  });

  it("fields carry what the inspector needs: ranges, steps, options and tooltips", () => {
    const rb = BUILTIN_SCHEMAS.find((s) => s.type === "RigidBody")!;
    expect(rb.fields.find((f) => f.key === "body")).toMatchObject({ type: "enum", options: ["dynamic", "kinematic", "fixed"] });
    expect(rb.fields.find((f) => f.key === "mass")).toMatchObject({ min: 0 });
    expect(rb.fields.find((f) => f.key === "groundMask")).toMatchObject({ type: "list", of: "text" });
    const box = BUILTIN_SCHEMAS.find((s) => s.type === "BoxCollider")!;
    expect(box.fields.map((f) => f.key)).toEqual(["width", "height", "offsetX", "offsetY", "restitution", "friction", "density", "sensor", "layer", "mask"]);
    expect(box.fields.find((f) => f.key === "width")).toMatchObject({ type: "int", min: 1 });
    const joint = BUILTIN_SCHEMAS.find((s) => s.type === "RevoluteJoint")!;
    expect(joint.fields.slice(0, 6).map((f) => f.key)).toEqual(["target", "anchorX", "anchorY", "targetAnchorX", "targetAnchorY", "collideConnected"]);
    expect(joint.fields[0]).toMatchObject({ type: "node" });
  });

  it("every `.grd` line the examples use validates against them", () => {
    const registry = createRegistry(BUILTIN_SCHEMAS);
    const src = `griddle 1
artboard A 96x64 {
  physics { gravity 0,300  scale 16  rate 60  layers [player, enemy]  deterministic false }
  group a {
    RigidBody { body: kinematic  mass: 2  groundMask: ["player"] }
    BoxCollider { width: 4  height: 4  layer: "enemy"  mask: ["player"] }
    CircleCollider { radius: 2  offsetX: 0.5  sensor: true }
    CapsuleCollider { width: 6  height: 10 }
    FixedJoint { target: a  anchorX: 1 }
    RevoluteJoint { limit: true  minAngle: -10  maxAngle: 10  motorSpeed: 30  motorForce: 5 }
    PrismaticJoint { axisX: 0  axisY: 1  limit: true }
    RopeJoint { length: 20 }
    KinematicMover { stepHeight: 4 }
  }
}
`;
    const { file, diagnostics } = parse(src);
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(validate(file, registry).map(formatDiagnostic)).toEqual([]);
  });

  it("a wrong value is a validation error, not a crash", () => {
    const { file } = parse(`griddle 1\nartboard A 8x8 {\n  group g {\n    BoxCollider { width: 0  mask: 3 }\n    RigidBody { body: floaty }\n  }\n}\n`);
    const codes = validate(file, createRegistry(BUILTIN_SCHEMAS)).map((d) => d.code);
    expect(codes).toContain("grd/field-range");
    expect(codes).toContain("grd/field-type");
  });
});

describe("registration", () => {
  it("registerPhysics registers every component with its schema in a runtime registry", () => {
    const registry = new RuntimeRegistry();
    registerPhysics(registry);
    expect(registry.all().map((i) => i.name).sort()).toEqual([...PHYSICS_COMPONENTS].sort());
    const rb = registry.get("RigidBody")!;
    expect(rb.ctor).toBe(physicsComponents.RigidBody);
    expect(rb.unique).toBe(true);
    expect(rb.schema.fields.map((f) => f.key)).toContain("gravityScale");
    expect(registry.get("KinematicMover")!.unique).toBe(true);
    expect(registry.get("BoxCollider")!.unique).toBe(false);
  });

  it("a runtime registry loads and runs a scene", async () => {
    const registry = new RuntimeRegistry();
    registerPhysics(registry);
    const { scene } = await loadPhysics(arena(`  rect a at 0,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { }\n  }`), { registry });
    run(scene, 30);
    expect(scene.find("a")!.y).toBeGreaterThan(10);
  });

  it("registerPhysics tells you when a schema is missing", () => {
    expect(() => registerPhysics(new RuntimeRegistry(), [])).toThrow(/no schema for physics component/);
  });

  it("a ComponentRegistry can register the module and sees the same schemas", () => {
    const registry = physicsRegistry();
    expect(registry.schemas().map((s) => s.type).sort()).toEqual([...PHYSICS_COMPONENTS].sort());
    expect(registry instanceof ComponentRegistry).toBe(true);
  });
});

describe("serialization of physics components", () => {
  it("property: serialize -> .grd -> parse -> deserialize is the identity for every physics schema and value", () => {
    const schemaArb = fc.constantFrom(...BUILTIN_PHYSICS);
    const arb = schemaArb.chain((schema) => fc.tuple(...schema.fields.map((f) => valueOfField(f))).map((values) => ({ schema, values: values as Value[] })));
    fc.assert(
      fc.property(arb, fc.boolean(), ({ schema, values }, disabled) => {
        const registry = physicsRegistry();
        const scene = new Scene({ registry });
        const node = addNode(scene, "g");
        const info = registry.get(schema.type)!;
        const c = node.addComponent(info.ctor)!;
        const rec = c as unknown as Record<string, unknown>;
        schema.fields.forEach((f, i) => (rec[f.key] = liveFromValue(values[i]!, f, rec[f.key])));
        c.enabled = !disabled;
        const block = serializeComponent(c);
        const text = print(fileWithComponent(block), createRegistry([schema]));
        const parsed = parse(text);
        expect(parsed.diagnostics).toEqual([]);
        const decl = parsed.file.decls[0];
        const back = decl?.kind === "artboard" ? decl.nodes[0]!.components[0]! : null;
        const problems: CoreDiagnostic[] = [];
        const read = deserializeComponent(schema, back!, problems);
        expect(problems).toEqual([]);
        expect(read.enabled).toBe(!disabled);
        read.values.forEach((v, i) => expect(valuesEqual(v, values[i]!), `${schema.type}.${schema.fields[i]!.key}`).toBe(true));
      }),
      { numRuns: 200 },
    );
  });
});

describe("diagnostic codes", () => {
  it("the list names every code the sources emit, and only those", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = new URL(".", import.meta.url);
    const found = new Set<string>();
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f === "test-support.ts") continue;
      for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/["'`](physics\/[a-z-]+)["'`]/g)) found.add(m[1]!);
    }
    expect([...found].sort()).toEqual([...PHYSICS_DIAGNOSTIC_CODES].sort());
  });
});
