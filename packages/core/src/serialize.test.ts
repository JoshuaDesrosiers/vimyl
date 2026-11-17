import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createRegistry, parse, print, valuesEqual, type ComponentNode, type Value } from "@griddle/lang";
import { Component, ComponentRegistry, Scene, deserializeComponent, field, liveFromValue, serializeComponent, valueFromLive, type CoreDiagnostic } from "./index";
import { classFromSchema, extrasArb, schemaWithValues } from "./test-arbitraries";
import { addNode, fileWithComponent, newScene } from "./test-support";

describe("serialize -> .grd -> parse -> deserialize is the identity (R3.6)", () => {
  it("holds for random schemas, values and unknown fields", () => {
    fc.assert(
      fc.property(schemaWithValues, extrasArb, fc.boolean(), ({ schema, values }, extras, disabled) => {
        const registry = new ComponentRegistry();
        const ctor = classFromSchema(schema);
        registry.register("Dyn", ctor, schema);
        const scene = new Scene({ registry });
        const node = addNode(scene, "g");
        const c = node.addComponent(ctor)!;
        const rec = c as unknown as Record<string, unknown>;
        schema.fields.forEach((f, i) => (rec[f.key] = liveFromValue(values[i]!, f, rec[f.key])));
        c.__extra = extras.map((e) => ({ key: e.key, value: e.value }));
        c.enabled = !disabled;

        const block = serializeComponent(c);
        // Only non-default fields are written.
        for (const f of block.fields) {
          const fs = schema.fields.find((s) => s.key === f.key);
          if (fs !== undefined) expect(valuesEqual(f.value, fs.default)).toBe(false);
        }

        const text = print(fileWithComponent(block), createRegistry([schema]));
        const parsed = parse(text);
        expect(parsed.diagnostics).toEqual([]);
        const decl = parsed.file.decls[0];
        const back = decl?.kind === "artboard" ? decl.nodes[0]!.components[0]! : null;
        expect(back).not.toBeNull();
        const problems: CoreDiagnostic[] = [];
        const read = deserializeComponent(schema, back!, problems);
        expect(problems.filter((p) => p.code !== "core/unknown-field")).toEqual([]);
        expect(problems.filter((p) => p.code === "core/unknown-field")).toHaveLength(extras.length);
        expect(read.enabled).toBe(!disabled);
        read.values.forEach((v, i) => {
          expect(valuesEqual(v, values[i]!), `${schema.fields[i]!.key}: ${JSON.stringify(v)} vs ${JSON.stringify(values[i])}`).toBe(true);
        });
        expect(read.extra.map((e) => e.key)).toEqual(extras.map((e) => e.key));
        read.extra.forEach((e, i) => expect(valuesEqual(e.value, extras[i]!.value)).toBe(true));
      }),
      { numRuns: 300 },
    );
  });

  it("live values survive valueFromLive / liveFromValue", () => {
    fc.assert(
      fc.property(schemaWithValues, ({ schema, values }) => {
        schema.fields.forEach((f, i) => {
          const live = liveFromValue(values[i]!, f, undefined);
          const back = valueFromLive(live, f, undefined);
          expect(back !== null && valuesEqual(back, values[i]!)).toBe(true);
        });
      }),
      { numRuns: 300 },
    );
  });
});

describe("serialization behavior", () => {
  class Speedy extends Component {
    @field({ min: 0, max: 100 }) speed = 48;
    @field() label = "hi";
    @field({ type: "node" }) target!: unknown;
    @field({ type: "prefab" }) gem!: unknown;
  }

  it("writes nothing for a default component and keeps disabled", () => {
    const scene = newScene({ Speedy });
    const c = addNode(scene, "a").addComponent(Speedy)!;
    expect(serializeComponent(c).fields).toEqual([]);
    c.enabled = false;
    expect(serializeComponent(c).disabled).toBe(true);
  });

  it("writes changed fields in schema order", () => {
    const scene = newScene({ Speedy });
    const c = addNode(scene, "a").addComponent(Speedy, { label: "yo", speed: 5 })!;
    expect(serializeComponent(c).fields.map((f) => [f.key, f.value])).toEqual([
      ["speed", { t: "num", v: 5 }],
      ["label", { t: "str", v: "yo" }],
    ]);
  });

  it("keeps the name of a reference that did not resolve (and the field is null)", () => {
    const scene = newScene({ Speedy });
    const node = addNode(scene, "a");
    const c = node.addComponent(Speedy, { target: "missing" })!;
    expect((c as unknown as { target: unknown }).target).toBeNull();
    expect(scene.diagnostics.map((d) => d.code)).toContain("core/unresolved-reference");
    expect(serializeComponent(c).fields.map((f) => [f.key, f.value])).toEqual([["target", { t: "ident", v: "missing" }]]);
  });

  it("coerces bad values with diagnostics instead of failing (R3.6 deserialize)", () => {
    const registry = new ComponentRegistry();
    registry.registerModule({ Speedy });
    const schema = registry.get("Speedy")!.schema;
    const at = { line: 2, col: 3, len: 1 };
    const field = (key: string, value: Value) => ({ kind: "field" as const, key, value, span: at, valueSpan: at, comments: [] });
    const problems: CoreDiagnostic[] = [];
    const read = deserializeComponent(
      schema,
      { type: "Speedy", disabled: false, fields: [field("speed", { t: "num", v: 500 }), field("label", { t: "num", v: 3 }), field("nope", { t: "bool", v: true }), field("speed", { t: "num", v: 1 })] },
      problems,
    );
    expect(read.values[0]).toEqual({ t: "num", v: 100 }); // clamped; the second `speed` is ignored
    expect(read.values[1]).toEqual({ t: "str", v: "hi" }); // wrong type: default
    expect(read.extra).toEqual([{ key: "nope", value: { t: "bool", v: true } }]);
    expect(problems.map((p) => p.code)).toEqual(["core/field-coerce", "core/field-coerce", "core/unknown-field"]);
    expect(problems[0]!.span).toEqual(at);
  });

  it("round-trips an unknown field through a script rename (the __extra field)", () => {
    const scene = newScene({ Speedy });
    const node = addNode(scene, "a");
    const c = node.addComponent(Speedy)!;
    c.__extra = [{ key: "oldField", value: { t: "num", v: 9 } }];
    const out = serializeComponent(c);
    expect(out.fields.map((f) => f.key)).toEqual(["oldField"]);
  });
});
